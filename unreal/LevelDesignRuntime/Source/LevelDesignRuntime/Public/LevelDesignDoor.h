#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "LevelDesignDoor.generated.h"

class UMaterialInterface;
class USceneComponent;
class UStaticMeshComponent;

/**
 * Generic playable door or drawbridge driven by a piece's closed/open states.
 * Supports smooth 90-degree hinging (drawbridge) and linear sliding (secret door).
 */
UCLASS(Blueprintable)
class LEVELDESIGNRUNTIME_API ALevelDesignDoor : public AActor
{
	GENERATED_BODY()

public:
	ALevelDesignDoor();
	virtual void OnConstruction(const FTransform& Transform) override;
	virtual void BeginPlay() override;
	virtual void Tick(float DeltaSeconds) override;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	bool bHingeMode = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	FVector ClosedSize = FVector(150.0f, 70.0f, 230.0f);

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	FVector OpenSize = FVector(150.0f, 70.0f, 20.0f);

	/** Relative offset of DoorMesh from actor origin in the closed state (used in Hinge mode). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	FVector ClosedMeshOffset = FVector::ZeroVector;

	/** Relative offset from closed center to open center (used in Slide mode). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	FVector OpenOffset = FVector(0.0f, 0.0f, 125.0f);

	/** Local hinge axis (used in Hinge mode). */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	FVector HingeAxis = FVector(1.0f, 0.0f, 0.0f);

	/** Rotation angle in degrees around HingeAxis from closed to open. */
	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	float HingeAngleDeg = -90.0f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	float MoveDuration = 1.5f;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	bool bStartOpen = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	bool bOneShot = false;

	UPROPERTY(EditAnywhere, BlueprintReadWrite, Category = "LevelDesign|Door")
	TObjectPtr<UMaterialInterface> DoorMaterial;

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Door")
	void Open();

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Door")
	void Close();

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Door")
	void Toggle();

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Door")
	void SetOpenImmediate(bool bNewOpen);

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Door")
	bool IsOpen() const { return bIsOpen; }

	UFUNCTION(BlueprintCallable, Category = "LevelDesign|Door")
	void Rebuild();

private:
	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> Root;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<USceneComponent> DoorPivot;

	UPROPERTY(VisibleAnywhere, Category = "Components")
	TObjectPtr<UStaticMeshComponent> DoorMesh;

	float CurrentAlpha = 0.0f;
	float TargetAlpha = 0.0f;
	bool bIsOpen = false;

	void UpdatePose();
};
